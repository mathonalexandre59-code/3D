import { describe, expect, it } from "vitest";
import {
  applyInteriorSteps,
  describeOpenUnit,
  INTERIOR_FORMS,
  INTERIOR_WORDS,
  interpretInterior,
  type OpenUnit,
} from "@/domain/assistant";
import { layoutBuilding } from "@/domain/building";
import { interiorOf, itemsIn, planProblem, roomsOf } from "@/domain/interior";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { counterId } from "./helpers";

const program = programFromBrief(HORIZON_BRIEF, counterId());
const layout = layoutBuilding(program);
function opened(typology: string): OpenUnit {
  const unit = layout.units.find((u) => u.typology === typology)!;
  const { shell, plan } = interiorOf(program, unit.unitId, layout)!;
  return { saved: { shell, plan }, design: program.design, shell, plan, rooms: roomsOf(plan, shell), roomId: null };
}
const open = opened("T3");
const run = (steps: string[], note: string | null = null, unit = open) => applyInteriorSteps({ kind: "interior", steps, note }, unit);
const NOTE = "Je propose des tons chauds.";

it("les règles comprennent toutes les phrases que l'IA peut écrire", () => {
  for (const form of INTERIOR_FORMS) {
    const list = Object.entries(INTERIOR_WORDS).find(([key]) => form.includes(`{${key}}`));
    for (const word of list?.[1] ?? [""]) {
      const rooms = ["la chambre 1", "la chambre 2", "la chambre 1"];
      const text = form
        .replace(/\{(?:couleur|sol|meuble|usage|type|but)\}/, word)
        .replace("{nombre}", form.includes("cm") ? "5" : "2")
        .replace(/\{pièce\}/g, () => rooms.shift()!);
      expect(interpretInterior(text, [], open), text).not.toBeNull();
    }
  }
});

it("décrit le logement ouvert sans rien d'autre que ses pièces et ses meubles", () => {
  const text = describeOpenUnit({ ...open, roomId: open.rooms.find((r) => r.name === "Chambre 1")!.id });
  expect(text).toMatch(/^T3 de 65 m²\n/);
  expect(text).toContain("- la chambre 1 (sélectionnée par l'utilisateur) : 9,4 m², murs blanc, sol parquet chêne, 1 × lit simple");
  expect(text.split("\n")).toHaveLength(1 + open.rooms.length);
  expect(text).not.toContain(open.shell.unitId);
});

describe("exécuter les phrases de l'IA", () => {
  it("les applique toutes, en un seul geste, avec l'intention en tête", () => {
    const { plan, text } = run(["Peins le séjour-cuisine en terre cuite", "Mets parquet foncé dans le séjour-cuisine", "Ajoute 1 plante dans le séjour-cuisine"], NOTE);
    expect(planProblem(plan!)).toBeNull();
    const living = roomsOf(plan!, open.shell).find((r) => r.kind === "living")!;
    expect(living).toMatchObject({ paint: "clay", floor: "walnut" });
    expect(plan!.items).toHaveLength(open.plan.items.length + 1);
    expect(text.startsWith(`${NOTE}\n\n• Murs`)).toBe(true);
  });
  it("une phrase voit le résultat de la précédente", () => {
    const { plan, text } = run(["Vide la chambre 1", "Ajoute 1 lit bébé dans la chambre 1"]);
    const room = roomsOf(plan!, open.shell).find((r) => r.name === "Chambre 1")!;
    expect(itemsIn(plan!, room).map((i) => i.type)).toEqual(["crib"]);
    expect(text).not.toContain("À vérifier");
    // La pièce agrandie garde son nom courant.
    const loft = run(["Supprime la cloison entre la chambre 1 et le séjour-cuisine", "Peins le séjour-cuisine en lin"]);
    expect(roomsOf(loft.plan!, open.shell).find((r) => r.kind === "living")).toMatchObject({ paint: "linen" });
  });
  it("dit ce qui n'a pas été fait, et ce que le plan y a perdu", () => {
    const { plan, text, suggestions } = run(["Installe un jacuzzi dans la chambre 1", "Agrandis la chambre 1", "Peins la chambre 1 en bleu clair"]);
    expect(plan).not.toBeNull();
    expect(text).toContain("Je n'ai pas pu tout faire :\n\n« Installe un jacuzzi dans la chambre 1 » : je ne sais pas le faire.");
    expect(suggestions[0]).toMatch(/^Déplace la cloison entre la chambre 1 et/);
    expect(run(["Crée une pièce bureau dans le séjour-cuisine"]).text).toMatch(/À vérifier sur le plan : .*« Bureau » n'a pas de fenêtre\./);
  });
  it("ne change rien quand rien n'est possible, et n'affiche pas l'intention", () => {
    expect(run(["Installe un jacuzzi"], NOTE)).toEqual({ plan: null, text: "« Installe un jacuzzi » : je ne sais pas le faire.", suggestions: [] });
    expect(run(["Vérifie le plan"], NOTE)).toMatchObject({ plan: null, text: expect.stringMatching(/^Je ne vois rien à revoir/) });
  });
  it.each(["Enregistre", "Annule", "Quitte le logement", "Entre dans le A101", "Visite la chambre 1"])("« %s » reste un geste de l'utilisateur", (step) => {
    expect(run([step]).plan).toBeNull();
  });
});
