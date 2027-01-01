import { describe, expect, it } from "vitest";
import { applyChange, type Operation } from "@/domain/changes";
import { interiorOf } from "@/domain/interior";
import type { Program } from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief, type RevisionInfo, type Scenario } from "@/domain/projects";
import type { Requirement } from "@/domain/requirements";
import { newSite, rectangle } from "@/domain/site";
import { describeNews, fingerprint, groundOperations, initials, listNames, mergeGround, personNameSchema, unitsTouched, type Ground } from "@/domain/team";

const horizon = programFromBrief(HORIZON_BRIEF);
const rule = (subject: Requirement["subject"], max: number, id: string = subject): Requirement => ({
  id, subject, typology: null, min: null, max, text: "", level: "required", source: { kind: "user", label: "", quote: "", page: null, date: null },
});
const note = (id: string, text: string): Requirement => ({ ...rule("note", 0, id), max: null, text });
const site = (width: number) => newSite({ outline: rectangle(width, 60), assumedShape: false, latitude: 50.6 }, []);

describe("deux personnes modifient le terrain et les consignes", () => {
  const base: Ground = { site: site(40), requirements: [rule("height", 12), rule("footprint_share", 50)] };

  it("additionne des changements différents", () => {
    const mine = { ...base, requirements: [rule("height", 15), rule("footprint_share", 50), note("n1", "Hall traversant")] };
    const theirs = { site: site(45), requirements: [rule("height", 12), rule("footprint_share", 40), note("n2", "Local à vélos")] };
    const merged = mergeGround(base, mine, theirs);
    expect(merged.clash).toBe(false);
    expect(merged.site).toEqual(site(45));
    expect(merged.requirements).toEqual([rule("height", 15), rule("footprint_share", 40), note("n2", "Local à vélos"), note("n1", "Hall traversant")]);
    // Une seule instruction à enregistrer : le terrain de l'autre y est déjà.
    expect(groundOperations(theirs, merged).map((o) => o.action)).toEqual(["set_requirements"]);
  });

  it("signale le même sujet changé des deux côtés, même sous un autre identifiant", () => {
    expect(mergeGround(base, { ...base, site: site(42) }, { ...base, site: site(45) })).toMatchObject({ clash: true, site: site(42) });
    const [mine, theirs] = [9, 15].map((max) => ({ ...base, requirements: [rule("height", max, `h${max}`), rule("footprint_share", 50)] }));
    expect(mergeGround(base, mine, theirs).clash).toBe(true);
    // Supprimée par l'un, changée par l'autre.
    expect(mergeGround(base, { ...base, requirements: [rule("footprint_share", 50)] }, theirs).clash).toBe(true);
  });

  it("ne signale rien quand les deux ont fait la même chose, ou que l'un n'a rien fait", () => {
    const changed = { ...base, requirements: [rule("height", 15)] };
    expect(mergeGround(base, changed, changed)).toEqual({ ...changed, clash: false });
    expect(mergeGround(base, base, changed)).toEqual({ ...changed, clash: false });
    expect(mergeGround(base, changed, base)).toEqual({ ...changed, clash: false });
    expect(groundOperations(base, structuredClone(base))).toEqual([]);
  });
});

describe("deux personnes aménagent des logements", () => {
  const after = (program: Program, ...operations: Operation[]) => {
    const result = applyChange(program, { operations, preserveTotalUnits: false });
    if (!result.ok) throw new Error(result.message);
    return result.program;
  };
  const [first, second] = horizon.units.map((u) => u.id);

  it("reconnaît le logement touché, et laisse les autres tranquilles", () => {
    const { plan } = interiorOf(horizon, first)!;
    const next = after(horizon, { action: "set_unit_plan", unitIds: [first], plan: { ...plan, items: [] } });
    expect(unitsTouched(horizon, next, [first])).toBe(true);
    expect(unitsTouched(horizon, next, [second])).toBe(false);
    expect(unitsTouched(horizon, next, [second, first])).toBe(true);
  });

  it("reconnaît un logement redimensionné ou supprimé", () => {
    const { typology } = horizon.units[0];
    expect(unitsTouched(horizon, after(horizon, { action: "set_typology_area", typology, area: 99 }), [first])).toBe(true);
    expect(unitsTouched(horizon, { ...horizon, units: horizon.units.slice(1) }, [first])).toBe(true);
    expect(unitsTouched(horizon, after(horizon, { action: "lock_total_units", totalUnits: 40 }), [first])).toBe(false);
  });
});

describe("ce que l'on dit à l'écran", () => {
  const info = (number: number, authorId: string | null = "lea"): RevisionInfo => ({
    id: `v${number}`, number, parentId: null, summary: `Changement ${number}`, prompt: null, createdAt: "2027-01-01T00:00:00Z", authorId,
  });
  const scenario = (id: string, number: number, author?: string | null): Scenario => ({ id, name: `Scénario ${id}`, isMain: id === "A", revision: { ...info(number, author), program: horizon } });
  const team = { me: "moi", people: [{ id: "lea", name: "Léa", email: null, role: "editor" as const }] };

  it("nomme l'auteur et ce qu'il a fait", () => {
    expect(describeNews(scenario("A", 3), scenario("A", 4), [info(4), info(3)], team)).toBe("Léa a enregistré la version 4 : Changement 4.");
    expect(describeNews(scenario("A", 3), scenario("A", 6, null), [6, 5, 4, 3].map((n) => info(n)), team)).toBe(
      "Un collègue a enregistré la version 6 (et 2 autres juste avant) : Changement 6.",
    );
    expect(describeNews(scenario("A", 3), scenario("A", 4, "moi"), [info(4)], team)).toBe("Vous avez enregistré ailleurs la version 4 : Changement 4.");
    expect(describeNews(scenario("A", 3), scenario("A", 4, null), [info(4)], null)).toBe("Une autre fenêtre a enregistré la version 4 : Changement 4.");
  });
  it("ne prétend pas savoir qui a annulé", () => {
    expect(describeNews(scenario("A", 3), scenario("A", 2), [info(3), info(2)], team)).toBe("Le programme vient d'être ramené à la version 2.");
  });
  it("se tait quand le scénario affiché n'a pas changé, et prévient s'il a disparu", () => {
    expect(describeNews(scenario("A", 3), { ...scenario("A", 3), name: "Nouveau nom" }, [info(3)], team)).toBeNull();
    expect(describeNews(scenario("B", 1), scenario("A", 3), [info(3)], team)).toBe("« Scénario B » vient d'être supprimé. Vous regardez maintenant « Scénario A ».");
  });
  it("écrit les noms et les initiales", () => {
    expect(["Léa Martin", "élodie", "Jean-Paul de la Tour", "a.durand", "  "].map(initials)).toEqual(["LM", "É", "JT", "AD", "?"]);
    expect([["Léa"], ["Léa", "Paul"], ["Léa", "Paul", "Jean"]].map(listNames)).toEqual(["Léa", "Léa et Paul", "Léa, Paul et Jean"]);
    expect(personNameSchema.parse("  Léa Martin ")).toBe("Léa Martin");
    for (const name of ["", "   ", "x".repeat(81), "Léa\nMartin"]) expect(personNameSchema.safeParse(name).success, name).toBe(false);
  });
});

it("reconnaît un état identique, quel que soit l'ordre des documents", () => {
  const state = { name: "N", city: "V", scenarios: [{ id: "a", name: "A", isMain: true, revisionId: "1" }], documents: [{ id: "x", name: "X" }, { id: "y", name: "Y" }], people: ["p", "q"] };
  expect(fingerprint({ ...state, documents: state.documents.toReversed() })).toBe(fingerprint(state));
  expect(fingerprint({ ...state, scenarios: [{ ...state.scenarios[0], revisionId: "2" }] })).not.toBe(fingerprint(state));
  expect(fingerprint({ ...state, documents: [] })).not.toBe(fingerprint(state));
  expect(fingerprint({ ...state, people: ["q", "p"] })).toBe(fingerprint(state));
  expect(fingerprint({ ...state, people: ["p"] })).not.toBe(fingerprint(state));
});
