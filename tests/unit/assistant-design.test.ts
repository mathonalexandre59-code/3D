import { describe, expect, it } from "vitest";
import { applyInteriorSteps, interpretInterior, interpretLocally, type InteriorReply, type OpenUnit } from "@/domain/assistant";
import { layoutBuilding } from "@/domain/building";
import { interiorOf, isBearing, planProblem, roomsOf, type Interior } from "@/domain/interior";
import type { Typology } from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { counterId } from "./helpers";

const program = programFromBrief({ ...HORIZON_BRIEF, mix: { T1: 2, T2: 10, T3: 20, T4: 10, T5: 0 } }, counterId());
const layout = layoutBuilding(program);
function opened(typology: Typology, change: (plan: Interior) => Interior = (p) => p): OpenUnit {
  const { shell, plan: base } = interiorOf(program, layout.units.find((u) => u.typology === typology)!.unitId, layout)!;
  const plan = change(base);
  return { saved: { shell, plan: base }, design: program.design, shell, plan, rooms: roomsOf(plan, shell), roomId: null };
}
const [T1, T2, T3, T4] = (["T1", "T2", "T3", "T4"] as const).map((t) => opened(t));
const ask = (text: string, open: OpenUnit | null) => interpretInterior(text, layout.units, open);
const variantsOf = (text: string, open: OpenUnit) => {
  const reply = ask(text, open);
  expect(reply?.kind, `${text} → ${JSON.stringify(reply && "text" in reply ? reply.text : reply)}`).toBe("variants");
  return reply as Extract<InteriorReply, { kind: "variants" }>;
};

describe("demander un autre plan", () => {
  it.each<[string, OpenUnit, object]>([
    ["Optimise cet appartement pour obtenir un T3 plus fonctionnel.", T3, { kind: "optimise" }],
    ["Optimise cet appartement pour obtenir un T3 plus fonctionnel.", T2, { kind: "convert", typology: "T3" }],
    ["Peux-tu optimiser le logement ?", T3, { kind: "optimise" }],
    ["Rends cet appartement plus fonctionnel", T3, { kind: "optimise" }],
    ["Propose-moi trois variantes pour ce logement", T3, { kind: "optimise" }],
    ["Optimise ce logement pour avoir un séjour plus grand", T2, { kind: "optimise", focus: "living" }],
    ["Optimise ce logement pour avoir plus de rangements", T3, { kind: "optimise", focus: "storage" }],
    ["Ajoute des rangements", T3, { kind: "optimise", focus: "storage" }],
    ["Il manque des placards", T3, { kind: "optimise", focus: "storage" }],
    ["Réduis le couloir", T3, { kind: "optimise", focus: "circulation" }],
    ["Modifie les circulations", T3, { kind: "optimise", focus: "circulation" }],
    ["Élargis le couloir", T3, { kind: "corridor" }],
    ["Réorganise la cuisine", T3, { kind: "kitchen" }],
    ["Modifie l'organisation de la cuisine", T3, { kind: "kitchen" }],
    ["Réorganise la salle de bains", T3, { kind: "bathroom" }],
    ["Ajoute une chambre", T2, { kind: "convert", typology: "T3" }],
    ["Je voudrais une chambre de plus", T3, { kind: "convert", typology: "T4" }],
    ["Supprime une chambre", T3, { kind: "convert", typology: "T2" }],
    ["Transforme ce T2 en T3", T2, { kind: "convert", typology: "T3" }],
    ["Transforme cet appartement en T4", T3, { kind: "convert", typology: "T4" }],
    ["Passe le logement en T5", T4, { kind: "convert", typology: "T5" }],
  ])("« %s »", (text, open, goal) => {
    const reply = variantsOf(text, open);
    expect(reply.goal).toEqual(goal);
    expect(reply.text).toContain("Rien n'est enregistré avant votre accord.");
    expect(reply.text).toContain(reply.variants[0].title);
  });
  it("explique pourquoi rien ne convient, avec une autre piste", () => {
    const strict = { ...T2, design: { ...program.design, rules: { bedroom: { level: "blocking" as const } } } };
    const reply = ask("Transforme ce T2 en T3", strict);
    expect(reply).toMatchObject({ kind: "message", text: expect.stringContaining("Aucun plan de T3 de 47 m²"), suggestions: ["Remplace 1 T2 par 1 T3"] });
    expect(interpretLocally("Remplace 1 T2 par 1 T3", program)).toMatchObject({ kind: "change" });
    expect(ask("Supprime une chambre", T1)).toMatchObject({ kind: "message", text: "Ce logement n'a pas de chambre à supprimer." });
  });
  it("une phrase à moitié comprise n'est pas exécutée", () => {
    for (const text of ["Optimise ce logement pour les chiens", "Transforme 5 T2 en T3", "Transforme ce T4 en T3", "Réorganise le quartier"]) expect(ask(text, T2)?.kind ?? null, text).not.toBe("variants");
  });
  it("signale que le logement ouvert n'est pas du type cité", () => {
    expect(ask("Transforme ce T2 en T3", T3)).toMatchObject({ kind: "message", text: expect.stringContaining("est un T3, pas un T2"), suggestions: ["Ouvre un T2"] });
    expect(ask("Transforme ce T2 en T4", T3)).toMatchObject({ suggestions: ["Ouvre un T2", "Transforme ce T3 en T4"] });
    expect(ask("Ouvre un T2", T3)).toMatchObject({ kind: "open" });
  });
  it("une demande sur plusieurs logements reste une demande sur le programme", () => {
    expect(ask("Transforme 5 T2 en 5 T3", T2)).toBeNull();
    expect(interpretLocally("Transforme 5 T2 en 5 T3", program)).toMatchObject({ kind: "change" });
  });
  it("sans logement ouvert, demande d'en ouvrir un", () => {
    for (const text of ["Optimise cet appartement pour obtenir un T3 plus fonctionnel", "Réorganise la cuisine", "Ajoute une chambre", "Transforme ce T2 en T3", "Transforme cet appartement en T4"])
      expect(ask(text, null), text).toMatchObject({ kind: "message", text: expect.stringContaining("Ouvrez-en un") });
  });
});

describe("ce que l'on sait du bâtiment", () => {
  const edit = (text: string, open: OpenUnit) => {
    const reply = ask(text, open);
    expect(reply?.kind, `${text} → ${JSON.stringify(reply && "text" in reply ? reply.text : reply)}`).toBe("edit");
    const { plan, text: answer } = reply as Extract<InteriorReply, { kind: "edit" }>;
    expect(planProblem(plan)).toBeNull();
    return { plan, answer, open: { ...open, plan, rooms: roomsOf(plan, open.shell) } };
  };
  it("un mur indiqué porteur n'est plus déplacé ni supprimé", () => {
    const { plan, answer, open } = edit("Le mur entre la chambre 1 et la chambre 2 est porteur", T3);
    expect(plan.walls.filter(isBearing)).toEqual([expect.objectContaining({ certainty: "declared" })]);
    expect(answer).toContain("il ne sera plus déplacé ni supprimé");
    for (const text of ["Supprime la cloison entre la chambre 1 et la chambre 2", "Déplace la cloison entre la chambre 1 et la chambre 2 de 20 cm vers la chambre 2"])
      expect(ask(text, open), text).toMatchObject({ kind: "message", text: expect.stringContaining("mur porteur") });
    const back = edit("Le mur entre la chambre 1 et la chambre 2 n'est pas porteur", open);
    expect(back.plan.walls.some(isBearing)).toBe(false);
    expect(ask("Abats le mur porteur", T3)).toMatchObject({ kind: "message", text: expect.stringContaining("il soutient le bâtiment") });
  });
  it("une gaine et un poteau se placent dans la pièce dite", () => {
    const { plan, answer, open } = edit("Ajoute une gaine dans la salle de bains", T3);
    expect(plan.fixtures).toEqual([expect.objectContaining({ kind: "shaft", certainty: "declared" })]);
    expect(answer).toContain("position et des dimensions provisoires");
    expect(edit("Il y a un poteau dans le séjour", open).plan.fixtures).toHaveLength(2);
    expect(ask("Ajoute un poteau", T3)).toMatchObject({ kind: "message", text: expect.stringContaining("Dans quelle pièce") });
    expect(ask("Déplace la gaine", open)).toMatchObject({ kind: "message", text: expect.stringContaining("ne se déplace pas") });
  });
  it("« Vérifie le plan » donne les niveaux, et ne promet aucune conformité", () => {
    const blocked = opened("T3", (plan) => plan);
    const reply = ask("Vérifie le plan", { ...blocked, design: { ...program.design, rules: { bedroom: { level: "blocking", value: 10 } } } });
    expect(reply).toMatchObject({ kind: "message", text: expect.stringMatching(/^1 point bloquant, .*Bloquant : « Chambre 1 » mesure 9,4 m²/s) });
    expect((reply as { text: string }).text).toContain("Il ne vaut pas vérification réglementaire");
  });
});

describe("les phrases de l'IA", () => {
  const run = (steps: string[], open = T3) => applyInteriorSteps({ kind: "interior", steps, note: null }, open);
  it("proposent des variantes, sans rien choisir à la place de l'utilisateur", () => {
    const { plan, variants, text } = run(["Transforme ce logement en T4", "Peins la chambre 1 en lin"]);
    expect(plan).toBeNull();
    expect(variants).toMatchObject({ goal: { kind: "convert", typology: "T4" } });
    expect(text).toContain("Une fois votre choix fait, redites-moi : « Peins la chambre 1 en lin ».");
  });
  it("une variante demandée après d'autres gestes est remise à plus tard", () => {
    const { plan, variants, text } = run(["Peins la chambre 1 en lin", "Optimise ce logement"]);
    expect(plan).not.toBeNull();
    expect(variants).toBeUndefined();
    expect(text).toContain("« Optimise ce logement » : redemandez-le-moi");
  });
});
