import { describe, expect, it } from "vitest";
import {
  asksWhatChanges,
  completeAnswer,
  describePointed,
  exampleRequests,
  interpretChoice,
  interpretFollowUp,
  interpretInterior,
  interpretLocally,
  interpretUnitSteps,
  listChangedUnits,
  NOTHING_POINTED,
  quantityOf,
  replyTo,
  sayRequest,
  UNIT_FORMS,
  unplacedRequest,
  usefulRequests,
  withQuantity,
  type Entry,
  type Pointed,
} from "@/domain/assistant";
import { isInSight, layoutBuilding } from "@/domain/building";
import { applyChange, changedRows, combineRequests, sortRows, unitChanges, type ChangeRequest } from "@/domain/changes";
import { computeMetrics, type Program } from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { counterId } from "./helpers";

const program = programFromBrief(HORIZON_BRIEF, counterId());
const layout = layoutBuilding(program);
const idOf = (label: string, on: Program = program) => layoutBuilding(on).units.find((u) => u.label === label)!.unitId;
const chosen: Pointed = { unitId: idOf("A102"), floor: 2, recent: [] };
const change = (text: string, pointed: Pointed = chosen, on = program): ChangeRequest => {
  const result = interpretLocally(text, on, [], pointed);
  expect(result?.kind, `${text} → ${JSON.stringify(result)}`).toBe("change");
  return (result as { request: ChangeRequest }).request;
};
const applied = (request: ChangeRequest, on = program): Program => {
  const result = applyChange(on, request);
  expect(result.ok, JSON.stringify(result)).toBe(true);
  return (result as { program: Program }).program;
};
const unit = (id: string, on: Program) => on.units.find((u) => u.id === id);

describe("modifier un logement ou un étage précis", () => {
  it("« ce logement » est celui que l'on a choisi sur la maquette", () => {
    const after = applied(change("Passe ce logement en T4"));
    expect(unit(chosen.unitId!, after)?.typology).toBe("T4");
    expect(unitChanges(program, after)).toMatchObject({ changed: [chosen.unitId], added: [], removed: [] });
    expect(applied(change("Supprime-le")).units).toHaveLength(39);
    expect(unit(chosen.unitId!, applied(change("Agrandis ce logement de 5 m²")))?.area).toBe(unit(chosen.unitId!, program)!.area + 5);
  });
  it("un numéro, plusieurs numéros, ceux d'un niveau", () => {
    expect(unit(idOf("B203"), applied(change("Passe le B203 en T4")))?.typology).toBe("T4");
    expect(applied(change("Supprime A101 et A103")).units).toHaveLength(38);
    const top = applied(change("Transforme les T2 du dernier étage en T3"));
    expect(top.units.filter((u) => u.floor === 2 && u.typology === "T2")).toHaveLength(0);
    expect(top.units.filter((u) => u.floor < 2 && u.typology === "T2")).toHaveLength(program.units.filter((u) => u.floor < 2 && u.typology === "T2").length);
  });
  it("des logements ajoutés à un niveau y restent", () => {
    const before = program.units.filter((u) => u.floor === 1).length;
    for (const text of ["Ajoute 2 T3 au R+1", "Ajoute 2 T3 au premier étage"]) expect(applied(change(text)).units.filter((u) => u.floor === 1)).toHaveLength(before + 2);
  });
  it("« fais un T5 au dernier étage », « ajoute un logement au rez-de-chaussée », « 2 étages de plus »", () => {
    expect(applied(change("Fais un T5 au dernier étage")).units.filter((u) => u.floor === 2 && u.typology === "T5")).toHaveLength(1);
    const reply = interpretLocally("Ajoute un logement au rez-de-chaussée", program) as { kind: string; suggestions: string[] };
    expect(reply).toMatchObject({ kind: "clarify", question: "De quel type ?" });
    for (const text of reply.suggestions) expect(applied(change(text)).units.filter((u) => u.floor === 0), text).toHaveLength(program.units.filter((u) => u.floor === 0).length + 1);
    expect(completeAnswer("un T3", { said: "Ajoute un logement au rez-de-chaussée", suggestions: reply.suggestions })[0]).toBe("Ajoute 1 T3 au RDC");
    expect(change("Je voudrais 2 étages de plus")).toEqual(change("Passe à 5 niveaux"));
  });
  it("rien de choisi : demande lequel, sans deviner", () => {
    const result = interpretLocally("Passe ce logement en T4", program);
    expect(result).toMatchObject({ kind: "clarify", question: expect.stringContaining("De quel logement") });
    expect(interpretLocally("Agrandis ce logement", program, [], chosen)).toMatchObject({ kind: "clarify", question: expect.stringContaining("De combien") });
  });
  it("un numéro qui n'existe pas est dit", () => {
    expect(interpretLocally("Passe le A999 en T4", program)).toMatchObject({ kind: "clarify", question: expect.stringContaining("A999") });
  });
  it("les règles comprennent toutes les phrases que l'IA peut écrire", () => {
    const words: Record<string, string[]> = { logement: ["ce logement", "A102", "A102 et A103", "les T2 du R+1", "2 T2 du R+1"], type: ["T4"], niveau: ["RDC", "R+1"] };
    for (const form of UNIT_FORMS) {
      for (const home of form.includes("{logement}") ? words.logement! : [""]) {
        for (const level of form.includes("{niveau}") ? words.niveau : [""]) {
          const text = form.replace("{logement}", home).replace("{type}", "T4").replace("{niveau}", level).replace(/\{[^}]+\}/g, "3");
          const result = interpretUnitSteps([text], program, chosen);
          expect(result.kind, `${text} → ${JSON.stringify(result)}`).toBe("change");
        }
      }
    }
  });
  it("dit à l'IA ce qui est choisi, sans identifiant", () => {
    const text = describePointed(program, chosen)!;
    expect(text).toContain("A102");
    expect(text).not.toContain(chosen.unitId);
    expect(describePointed(program, NOTHING_POINTED)).toBeNull();
  });
});

describe("la suite d'une demande", () => {
  const next = (first: string, text: string, state: "pending" | "accepted") => {
    const request = change(first);
    const on = state === "pending" ? program : applied(request);
    return interpretFollowUp(text, { program: on, pending: state === "pending" ? request : null, accepted: state === "accepted" ? request : null }, [], chosen);
  };
  it.each([
    ["Remplace 5 T2 par 5 T3", "Plutôt 2", "Remplace 2 T2 par 2 T3"],
    ["Remplace 5 T2 par 5 T3", "finalement mets en 3", "Remplace 3 T2 par 3 T3"],
    ["Remplace 5 T2 par 5 T3", "plutôt des T4", "Remplace 5 T2 par 5 T4"],
    ["Remplace 5 T2 par 5 T3", "1 de moins", "Remplace 4 T2 par 4 T3"],
    ["Remplace 5 T2 par 5 T3", "et enlève 2 T4 aussi", "Retire 5 T2, 2 T4 et ajoute 5 T3"],
    ["Remplace 5 T2 par 5 T3", "et réduis les T2 à 45 m²", "Remplace 5 T2 par 5 T3, puis passe la surface des T2 à 45 m²"],
    ["Ajoute 3 T4", "encore un", "Ajoute 4 T4"],
    ["Ajoute 3 T4", "plutôt au R+2", "Ajoute 3 T4 au R+2"],
    ["Ajoute 3 T4", "pareil pour les T3", "Ajoute 3 T3, 3 T4"],
    ["Passe à 4 niveaux", "plutôt 5", "Passe le bâtiment à 5 niveaux"],
    ["Passe ce logement en T3", "plutôt en T4", "Passe A102 en T4"],
    ["Passe ce logement en T3", "et A105 aussi", "Passe A102 en T3, puis passe A105 en T3"],
  ])("en attente, « %s » puis « %s »", (first, text, expected) => {
    expect(next(first, text, "pending")).toMatchObject({ kind: "change", prompt: expected });
  });
  it.each([
    // « 2 » au lieu de 5 : trois reviennent en arrière, et la réponse le dit.
    ["Remplace 5 T2 par 5 T3", "Plutôt 2", "Remplace 3 T3 par 3 T2"],
    ["Ajoute 3 T4", "Plutôt 2", "Retire 1 T4"],
    ["Ajoute 3 T4", "encore un", "Ajoute 1 T4"],
    ["Ajoute 3 T4", "pareil pour les T3", "Ajoute 3 T3"],
  ])("déjà acceptée, « %s » puis « %s »", (first, text, expected) => {
    expect(next(first, text, "accepted")).toMatchObject({ kind: "change", prompt: expected });
  });
  it("ne prend pas une nouvelle demande pour une suite", () => {
    for (const text of ["Ajoute 3 T4", "Montre le R+1", "Combien de T2 ?", "ok"]) expect(next("Remplace 5 T2 par 5 T3", text, "pending"), text).toBeNull();
    expect(interpretFollowUp("plutôt 2", { program, pending: null, accepted: null }, [], chosen)).toBeNull();
  });
  it("la demande redite donne exactement la même modification", () => {
    for (const text of ["Remplace 5 T2 par 5 T3", "Ajoute 3 T4", "Retire 2 T2", "Passe la surface des T2 à 45 m²", "Passe le bâtiment à 4 niveaux", "Passe ce logement en T3", "Ajoute 2 T3 au R+1", "Supprime A101"]) {
      const request = change(text);
      const said = sayRequest(request, program)!;
      expect(change(said, NOTHING_POINTED), `${text} → ${said}`).toEqual(request);
    }
  });
});

describe("régler et réunir des propositions", () => {
  it("les boutons − et + changent la quantité, rien d'autre", () => {
    const request = change("Remplace 5 T2 par 5 T3");
    expect(quantityOf(request, program)).toMatchObject({ value: 5, min: 1, max: 10, label: "5 logements" });
    expect(withQuantity(request, 6)).toEqual(change("Remplace 6 T2 par 6 T3"));
    expect(quantityOf(change("Passe à 4 niveaux"), program)).toMatchObject({ value: 4, label: "4 niveaux" });
    expect(quantityOf(change("Supprime ce logement"), program)).toBeNull();
    // Une demande qui précise aussi la répartition garde cette précision.
    const spread = change("Remplace 4 T2 par 4 T3 et répartis les logements sur les trois étages");
    expect(quantityOf(spread, program)).toMatchObject({ value: 4 });
    expect(withQuantity(spread, 5)).toEqual(change("Remplace 5 T2 par 5 T3 et répartis les logements sur les trois étages"));
    expect(quantityOf(change("Remplace 5 T2 par 5 T3 et passe à 4 niveaux"), program)).toBeNull();
  });
  it("deux demandes réunies donnent le même bâtiment que l'une après l'autre", () => {
    const [first, second] = [change("Ajoute 3 T4"), change("Passe la surface des T2 à 45 m²")];
    const both = applied(combineRequests(first, second)!);
    const oneByOne = applied(second, applied(first));
    expect(computeMetrics(both)).toEqual(computeMetrics(oneByOne));
  });
  it("les lignes à lire d'abord, le détail ensuite, sans rien perdre", () => {
    const rows = changedRows(program, applied(change("Remplace 5 T2 par 5 T3")));
    const { main, detail } = sortRows(rows);
    expect(main.map((r) => r.key)).toEqual(["T2", "T3", "area"]);
    expect([...main, ...detail].map((r) => r.key).sort()).toEqual(rows.map((r) => r.key).sort());
    // L'objet même de la demande n'est jamais rangé dans le détail.
    expect(sortRows(changedRows(program, applied(change("Passe la surface des T2 à 45 m²")))).main.map((r) => r.key)).toContain("area-T2");
  });
  it("dit quels logements changent, avec les numéros affichés", () => {
    for (const text of ["Quels logements ont changé ?", "quels logements changent", "Qu'est-ce qui change ?"]) expect(asksWhatChanges(text), text).toBe(true);
    expect(asksWhatChanges("Change les logements")).toBe(false);
    expect(listChangedUnits(program, applied(change("Passe ce logement en T4")))).toMatch(/^Modifiés : A102 \(T2 → T4\)\./);
    expect(listChangedUnits(program, program)).toBe("Aucun logement ne change.");
  });
});

describe("les réponses courtes", () => {
  it("« la deuxième », « garde la première », « celle-là »", () => {
    expect(interpretChoice("la deuxième", 3)).toEqual({ rank: 1, keep: false });
    expect(interpretChoice("Garde la première", 3)).toEqual({ rank: 0, keep: true });
    expect(interpretChoice("garde celle-là", 3, 2)).toEqual({ rank: 2, keep: true });
    expect(interpretChoice("la dernière", 3)).toEqual({ rank: 2, keep: false });
    for (const text of ["la quatrième", "garde celle-là", "Ajoute 3 T4"]) expect(interpretChoice(text, 3), text).toBeNull();
  });
  it("complète la question posée, avec les seuls mots dits", () => {
    const rooms = { said: "Agrandis une chambre", suggestions: ["Agrandis la chambre 1", "Agrandis la chambre 2"] };
    for (const text of ["la chambre 2", "la 2", "la deuxième"]) expect(completeAnswer(text, rooms)[0], text).toBe("Agrandis la chambre 2");
    const size = completeAnswer("de 5 m²", { said: "Agrandis ce logement", suggestions: ["Agrandis A102 de 3 m²", "Agrandis A102 de 5 m²"] });
    expect(size).toContain("Agrandis ce logement de 5 m²");
    for (const text of ["A102", "le A102", "c'est le A102"]) expect(completeAnswer(text, { said: "Passe ce logement en T4", suggestions: [] }), text).toEqual(["Passe A102 en T4"]);
    expect(completeAnswer("A102", { said: "Supprime-le", suggestions: [] })).toEqual(["Supprime A102"]);
    // Une phrase entière n'est pas une réponse.
    expect(completeAnswer("je voudrais surtout que le bâtiment soit plus haut", rooms)).toEqual([]);
  });
});

describe("une demande qui attendait de savoir de quel logement il s'agit", () => {
  const say = (kind: "user" | "message", text: string, id: number) => (kind === "user" ? { id, kind, text } : { id, kind, text, suggestions: [], table: null, byAi: false });
  const talk = (...lines: string[]) => lines.map((text, i) => say(i % 2 ? "message" : "user", text, i)) as Entry[];
  const question = (interpretLocally("Passe ce logement en T4", program) as { question: string }).question;
  const inside = (interpretInterior("Peins le séjour en vert", layout.units, null) as { text: string }).text;
  it("est proposée telle quelle dès qu'un logement est choisi", () => {
    expect(unplacedRequest(talk("Passe ce logement en T4", question), program, chosen.unitId)).toBe("Passe ce logement en T4");
    expect(unplacedRequest(talk("Peins le séjour en vert", inside, "Entre dans le A102", "Vous êtes dans le logement A102."), program, chosen.unitId)).toBe("Peins le séjour en vert");
    expect(unplacedRequest(talk("Passe ce logement en T4", question), program, null)).toBeNull();
  });
  it("ne l'est plus une fois reprise, ou si elle ne change rien", () => {
    expect(unplacedRequest(talk("Passe ce logement en T4", question, "Passe ce logement en T4", "Ce logement est déjà un T4."), program, chosen.unitId)).toBeNull();
    expect(unplacedRequest(talk("Passe ce logement en T2", question), program, chosen.unitId)).toBeNull();
    expect(unplacedRequest(talk("Combien de T2 ?", "10 T2."), program, chosen.unitId)).toBeNull();
  });
});

describe("les idées proposées", () => {
  const places: [string, Pointed][] = [
    ["rien de choisi", NOTHING_POINTED],
    ["un logement", chosen],
    ["un niveau", { ...NOTHING_POINTED, floor: 1 }],
  ];
  it.each(places)("%s : trois idées au plus, toutes réalisables", (_, pointed) => {
    const ideas = usefulRequests(program, pointed);
    expect(ideas.length).toBeGreaterThan(0);
    expect(ideas.length).toBeLessThanOrEqual(3);
    for (const text of ideas) {
      const result = interpretLocally(text, program, [], pointed);
      expect(result, text).not.toBeNull();
      if (result?.kind === "change") expect(replyTo(result, program).kind, text).toBe("proposal");
    }
  });
  it("parlent du logement choisi", () => {
    expect(usefulRequests(program, chosen)[0]).toMatch(/ce logement/);
    expect(usefulRequests(program, NOTHING_POINTED)[0]).toBe(exampleRequests(computeMetrics(program))[0]);
  });
});

it("un logement de la façade arrière ne se voit que de l'arrière", () => {
  const middle = (side: string) => layout.units.find((u) => u.side === side && !u.gables.left && !u.gables.right)!;
  const sees = (side: string, z: number) => isInSight(layout, new Set([middle(side).unitId]), { x: layout.center.x, z });
  expect([sees("front", 80), sees("front", -80), sees("back", 80), sees("back", -80)]).toEqual([true, false, false, true]);
  expect(isInSight(layout, new Set(), { x: 0, z: 80 })).toBe(false);
});
