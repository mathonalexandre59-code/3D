import { describe, expect, it } from "vitest";
import { interpretLocally, interpretationSchema, replyTo } from "@/domain/assistant";
import { applyChange } from "@/domain/changes";
import { TYPOLOGIES, byTypology, computeMetrics, type ByTypology } from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { counterId } from "./helpers";

const horizon = programFromBrief(HORIZON_BRIEF, counterId());
const understand = (text: string) => {
  const result = interpretLocally(text, horizon);
  if (result) expect(interpretationSchema.parse(result)).toEqual(result);
  return result;
};
const operations = (text: string) => {
  const result = understand(text);
  return result?.kind === "change" ? result.request.operations : result;
};
const mix = (changes: Partial<ByTypology<number>>) => ({
  action: "update_typology_distribution",
  changes: { ...byTypology(() => 0), ...changes },
});
const respond = (text: string) => {
  const result = understand(text);
  if (!result || result.kind === "history" || result.kind === "variants" || result.kind === "scenario") {
    throw new Error(`Réponse inattendue à « ${text} »`);
  }
  return replyTo(result, horizon);
};
const answer = (text: string) => {
  const reply = respond(text);
  return reply.kind === "message" ? reply.text : reply.kind;
};

describe("exemples du cahier des charges, compris sans IA", () => {
  it("test de démonstration complet", () => {
    const text =
      "Remplace cinq T2 par cinq T3, conserve le nombre total de logements et répartis les logements de manière cohérente sur les trois étages.";
    expect(understand(text)).toEqual({
      kind: "change",
      assumption: null,
      request: { operations: [mix({ T2: -5, T3: 5 }), { action: "redistribute_floors" }], preserveTotalUnits: true },
    });
    const reply = respond(text);
    if (reply.kind !== "proposal") throw new Error(reply.kind);
    const { action, summary, keptTotal } = reply.proposal;
    const result = action.type === "change" ? applyChange(horizon, action.request) : null;
    if (!result?.ok) throw new Error("Proposition inapplicable");
    const metrics = computeMetrics(result.program);
    expect(TYPOLOGIES.map((t) => metrics.byTypology[t].count)).toEqual([0, 5, 25, 10, 0]);
    expect([metrics.totalUnits, metrics.habitableArea]).toEqual([40, 2680]);
    expect([summary, keptTotal]).toEqual(["5 T2 en moins, 5 T3 en plus", 40]);
  });

  it("la version avec rappel du contexte", () => {
    expect(
      understand(
        "Sur cette résidence de 40 logements, remplace 5 T2 par 5 T3, conserve le nombre total de logements et répartis les appartements de manière cohérente sur les étages.",
      ),
    ).toMatchObject({ kind: "change", request: { preserveTotalUnits: true } });
    expect(understand("Sur cette résidence de 60 logements, remplace 5 T2 par 5 T3")?.kind).toBe("clarify");
  });

  it.each([
    ["Ajoute 3 T4.", [mix({ T4: 3 })]],
    ["Remplace 5 T2 par 5 T3.", [mix({ T2: -5, T3: 5 })]],
    ["Réduis la surface moyenne des T2 à 45 m².", [{ action: "set_typology_area", typology: "T2", area: 45 }]],
    ["Répartis les logements de manière équilibrée sur les étages.", [{ action: "redistribute_floors" }]],
    ["Conserve 40 logements au total.", [{ action: "lock_total_units", totalUnits: 40 }]],
  ])("%s", (text, expected) => expect(operations(text)).toEqual(expected));

  it("demande une précision pour « davantage de logements familiaux »", () => {
    const result = understand("Je veux davantage de logements familiaux.");
    expect(result?.kind).toBe("clarify");
    // Chaque piste proposée est elle-même une demande comprise.
    for (const s of result?.kind === "clarify" ? result.suggestions : []) expect(understand(s)?.kind).toBe("change");
  });

  it("répond aux questions avec les chiffres du moteur", () => {
    expect(answer("Quelle est la surface habitable totale ?")).toContain("2 590 m²".replace(" ", "\u202f"));
    expect(answer("Quels sont les points de vigilance de ce programme ?")).toContain("Aucune incohérence détectée");
  });

  it("annonce ce qui n'est pas encore disponible", () => {
    expect(understand("Propose-moi trois variantes de programmation.")).toEqual({ kind: "variants", count: 3, items: [] });
  });
});

describe("autres formulations", () => {
  it.each([
    ["Peux-tu remplacer cinq deux-pièces par cinq trois-pièces, s'il te plaît ?", [mix({ T2: -5, T3: 5 })]],
    ["Je voudrais transformer 2 F3 en studios", [mix({ T3: -2, T1: 2 })]],
    ["ajoute 2 T3 et un T4 puis retire vingt-et-un T2", [mix({ T3: 2, T4: 1, T2: -21 })]],
    ["Supprime tous les T4", [mix({ T4: -10 })]],
    ["Augmente la surface des T3 de 5 m²", [{ action: "adjust_typology_area", typology: "T3", delta: 5, unit: "m2" }]],
    ["Réduis les T4 de 10 %", [{ action: "adjust_typology_area", typology: "T4", delta: -10, unit: "percent" }]],
    [
      "Passe la surface des T2 à 46,5 m² et celle des T3 à 62 m²",
      [
        { action: "set_typology_area", typology: "T2", area: 46.5 },
        { action: "set_typology_area", typology: "T3", area: 62 },
      ],
    ],
    ["Ajoute un étage", [{ action: "set_floor_count", floorCount: 4 }]],
    ["Passe le bâtiment à cinq niveaux", [{ action: "set_floor_count", floorCount: 5 }]],
    ["Équilibre les étages", [{ action: "redistribute_floors" }]],
    ["Libère le total de logements", [{ action: "lock_total_units", totalUnits: null }]],
  ])("%s", (text, expected) => expect(operations(text)).toEqual(expected));

  it("ne pose pas de contrainte durable quand le total est une condition de la demande", () => {
    for (const text of ["Remplace 5 T2 par 5 T3 en conservant 40 logements", "Remplace 5 T2 par 5 T3 sans changer le total"]) {
      expect(understand(text)).toMatchObject({
        request: { operations: [{ action: "update_typology_distribution" }], preserveTotalUnits: true },
      });
      expect(operations(text)).toHaveLength(1);
    }
  });

  it("explique quand « les T2 » est compris comme « tous les T2 »", () => {
    expect(understand("Remplace les T2 par des T3")).toMatchObject({ assumption: expect.stringContaining("les 10 T2") });
  });

  it.each([
    "Ajoute des T4",
    "Remplace des T2 par des T3",
    "Réduis les T2 à 50 m²",
    "Supprime les T5",
    "Répartis les logements sur les cinq étages",
    "Je veux plus de T3",
  ])("demande une précision : %s", (text) => expect(understand(text)?.kind).toBe("clarify"));
});

describe("questions", () => {
  it.each([
    ["Combien de logements ?", "40 logements"],
    ["Combien y a-t-il de T3 au R+1 ?", "6 T3 au niveau R+1"],
    ["Combien de T2 au deuxième étage ?", "3 T2 au niveau R+2"],
    ["Combien de T4 au rez-de-chaussée ?", "3 T4 au niveau RDC"],
    ["Quelle est la surface moyenne des T2 ?", "47 m²"],
    ["Quelle est la surface des T2 et des T3 ?", "470 m²"],
    ["Combien d'étages ?", "3 niveaux"],
    ["Combien de logements par étage ?", "R+1 : 14 logements"],
    ["Combien de T3 au R+7 ?", "n'a pas de niveau R+7"],
    ["Quel est le budget ?", "ne sont renseignés"],
    ["Quelle est la surface des parties communes ?", "ne sont renseignés"],
    ["Quelle est la surface du R+1 ?", "906 m²"],
    ["Résume le programme", "10 T2, 20 T3, 10 T4"],
  ])("%s", (text, expected) => expect(answer(text)).toContain(expected));
});

/** Plutôt ne rien faire que faire la moitié : ces phrases sont laissées à l'IA. */
describe("n'exécute jamais une demande comprise à moitié", () => {
  it.each([
    "",
    "Bonjour",
    "Ne remplace pas 5 T2 par 5 T3",
    "Remplace 5 T2 par 5 T3 côté sud",
    "Remplace 5 T2 par 5 T3 seulement si le budget le permet",
    "Ajoute 3 T4 au rez-de-chaussée",
    "Remplace la moitié des T2 par des T3",
    "Remplace les T2 par un T3",
    "Ajoute 3 T4 ou 4 T3",
    "Combien de T4 faut-il ajouter pour atteindre 3 000 m² ?",
    "Que se passe-t-il si je supprime les T2 ?",
    "Quelle surface faut-il pour un T3 ?",
    "Quelle est la surface du terrain ?",
    "Combien de logements sociaux ?",
    "Conserve le nombre de T2",
    "Remplace 5 T2 et 3 T3 par des T4",
    "Ajoute trois T4 au total",
    "Ajoute un niveau de parking",
    "Je ne veux plus de T2",
    "Réduis la surface des T2 à 45 m² au rez-de-chaussée",
    "Passe les T2 à 5",
    "Supprime le dernier étage",
    "Ajoute 1,5 T3",
    "Remplace 5 T2 par 5 T3 et fais une piscine",
    "Refais la façade",
    "Rétablis l'équilibre entre les T2 et les T3",
    "Compare avec d'autres résidences",
  ])("« %s »", (text) => expect(understand(text)).toBeNull());
});
