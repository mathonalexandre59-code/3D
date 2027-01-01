import { describe, expect, it } from "vitest";
import { interiorExamples, interpretInterior, type InteriorReply, type OpenUnit } from "@/domain/assistant";
import { layoutBuilding } from "@/domain/building";
import { clearItems, interiorOf, planProblem, roomsOf, type Interior } from "@/domain/interior";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { counterId } from "./helpers";

const program = programFromBrief(HORIZON_BRIEF, counterId());
const layout = layoutBuilding(program);
const T3 = layout.units.find((u) => u.typology === "T3")!;

function opened(change?: (plan: Interior) => Interior): OpenUnit {
  const { shell, plan: base } = interiorOf(program, T3.unitId, layout)!;
  const plan = change ? change(base) : base;
  return { saved: { shell, plan: base }, design: program.design, shell, plan, rooms: roomsOf(plan, shell), roomId: null };
}
const open = opened();
const ask = (text: string, unit: OpenUnit | null = open) => interpretInterior(text, layout.units, unit);
const names = (plan: Interior) => roomsOf(plan, open.shell).map((r) => r.name).sort();
const edited = (text: string, unit = open) => {
  const reply = ask(text, unit);
  expect(reply?.kind, `${text} → ${JSON.stringify(reply && "text" in reply ? reply.text : reply)}`).toBe("edit");
  const { plan, text: answer } = reply as Extract<typeof reply, { kind: "edit" }>;
  expect(planProblem(plan), text).toBeNull();
  return { plan, answer, unit: { ...unit, plan, rooms: roomsOf(plan, unit.shell) } };
};
const count = (plan: Interior, ...types: string[]) => plan.items.filter((i) => types.includes(i.type)).length;

it("distingue un meuble compté, un meuble et une pièce", () => {
  expect(count(edited("Ajoute 2 lits simples dans la chambre 1").plan, "bed_single")).toBe(count(open.plan, "bed_single") + 2);
  expect(count(edited("Ajoute un bureau dans la chambre 2").plan, "desk")).toBe(count(open.plan, "desk") + 1);
  expect(names(edited("Crée une pièce bureau dans le séjour").plan)).toContain("Bureau");
});

describe("entrer dans un logement", () => {
  it("ouvre le logement nommé, ou le premier du type demandé", () => {
    for (const text of [`Entre dans le ${T3.label}`, `ouvre le logement ${T3.label}`, `Montre-moi l'intérieur du ${T3.label}`, `Aménage l'appartement ${T3.label}`]) {
      expect(ask(text, null), text).toEqual({ kind: "open", unitId: T3.unitId, walk: false });
    }
    expect(ask(`Visite le ${T3.label}`, null)).toEqual({ kind: "open", unitId: T3.unitId, walk: true });
    expect(ask("Je voudrais visiter un T3", null)).toMatchObject({ kind: "open", unitId: T3.unitId });
  });
  it("le dit quand le logement n'existe pas", () => {
    expect(ask("Entre dans le Z999", null)).toMatchObject({ kind: "message", text: expect.stringContaining("Z999") });
    expect(ask("Visite un T5", null)).toMatchObject({ kind: "message" });
  });
  it("demande d'ouvrir un logement avant de le modifier", () => {
    expect(ask("Ajoute un canapé dans le séjour", null)).toMatchObject({ kind: "message", text: expect.stringContaining("Ouvrez-en un") });
  });
});

describe("modifier l'intérieur", () => {
  it("ferme la cuisine, puis la rouvre", () => {
    expect(names(open.plan)).toContain("Séjour · Cuisine");
    const closed = edited("Ferme la cuisine");
    expect(names(closed.plan)).toEqual(expect.arrayContaining(["Séjour", "Cuisine"]));
    for (const text of ["Ouvre la cuisine sur le séjour", "ouvre la cuisine", "Supprime la cloison entre la cuisine et le salon", "Réunis le séjour et la cuisine"]) {
      expect(names(edited(text, closed.unit).plan), text).toContain("Séjour · Cuisine");
    }
    expect(ask("Ferme la cuisine", closed.unit)).toMatchObject({ kind: "message" });
  });
  it("divise une pièce, avec ou sans usage pour la nouvelle", () => {
    expect(names(edited("Divise le séjour en deux").plan).length).toBe(names(open.plan).length + 1);
    expect(names(edited("Crée un dressing dans la chambre 2").plan)).toContain("Dressing");
  });
  it("déplace une cloison, dans la limite du possible", () => {
    const { plan } = edited("Déplace la cloison entre la chambre 1 et la chambre 2 de 10 cm vers la chambre 2");
    const area = (p: Interior, name: string) => roomsOf(p, open.shell).find((r) => r.name === name)!.area;
    expect(area(plan, "Chambre 1")).toBeGreaterThan(area(open.plan, "Chambre 1") + 0.3);
    expect(ask("Déplace la cloison entre la chambre 1 et la chambre 2 de 9 m vers la droite")).toMatchObject({ kind: "message", text: expect.stringContaining("ne peut avancer que") });
  });
  it("ajoute et retire des meubles", () => {
    expect(count(edited("Ajoute un bureau dans la chambre 2").plan, "desk")).toBe(count(open.plan, "desk") + 1);
    expect(count(edited("Mets deux fauteuils dans le séjour").plan, "armchair")).toBe(count(open.plan, "armchair") + 2);
    expect(count(edited("Enlève tous les lits").plan, "bed_double", "bed_single", "bunk_bed")).toBe(0);
    expect(count(edited("Retire le lit de la chambre 1").plan, "bed_double", "bed_single")).toBe(1);
    expect(ask("Retire le lit")).toMatchObject({ kind: "message", suggestions: [expect.stringContaining("chambre 1"), expect.stringContaining("chambre 2")] });
  });
  it("vide et meuble", () => {
    const empty = edited("Vide le logement");
    expect(empty.plan.items).toHaveLength(0);
    expect(edited("Meuble le séjour", empty.unit).plan.items.length).toBeGreaterThan(3);
    expect(edited("Meuble tout le logement", empty.unit).plan.items.length).toBeGreaterThan(12);
    expect(ask("Vide le séjour", opened((p) => clearItems(p)))).toMatchObject({ kind: "message" });
  });
  it("change les sols, les couleurs, l'usage et les portes", () => {
    const room = (p: Interior, name: string) => roomsOf(p, open.shell).find((r) => r.name === name)!;
    expect(room(edited("Peins la chambre 1 en vert").plan, "Chambre 1").paint).toBe("sage");
    expect(room(edited("Mets du carrelage dans l'entrée").plan, "Entrée").floor).toBe("tile");
    expect(roomsOf(edited("Repeins tout le logement en beige").plan, open.shell).every((r) => r.paint === "linen")).toBe(true);
    expect(ask("Peins le séjour en rouge")).toMatchObject({ kind: "message", text: expect.stringContaining("teintes disponibles") });
    const office = edited("Transforme la chambre 2 en bureau").plan;
    expect(names(office)).toContain("Bureau");
    expect(count(office, "desk")).toBeGreaterThan(0);
    const doors = open.plan.doors.length;
    expect(edited("Ajoute une porte entre la chambre 1 et la chambre 2").plan.doors).toHaveLength(doors + 1);
    expect(edited("Supprime la porte entre l'entrée et la chambre 1").plan.doors).toHaveLength(doors - 1);
  });
  it("répond aux questions et suit les ordres de navigation", () => {
    expect(ask("Quelles sont les surfaces des pièces ?")).toMatchObject({ kind: "message", text: expect.stringContaining("Total") });
    expect(ask("Vérifie le plan")).toMatchObject({ kind: "message", text: expect.stringContaining("réglementaire") });
    expect(ask("Visite la chambre 2")).toMatchObject({ kind: "visit" });
    expect(ask("Annule")).toEqual({ kind: "undo" });
    expect(ask("Enregistre le plan")).toEqual({ kind: "save" });
    expect(ask("Retour au bâtiment")).toEqual({ kind: "close" });
  });
  it("comprend les tournures courantes", () => {
    expect(names(edited("Je voudrais une cuisine fermée").plan)).toContain("Cuisine");
    expect(count(edited("Remplace la baignoire par une douche").plan, "shower", "bathtub")).toBe(1);
    expect(count(edited("Ajoute une table pour 6").plan, "dining_6")).toBe(count(open.plan, "dining_6") + 1);
    const blue = roomsOf(edited("Peins les chambres en bleu").plan, open.shell).filter((r) => r.paint === "sky");
    expect(blue.map((r) => r.name).sort()).toEqual(["Chambre 1", "Chambre 2"]);
    expect(ask("Quelle est la surface de la chambre 1 ?")).toMatchObject({ kind: "message", text: expect.stringContaining("m²") });
    expect(ask("Ajoute une fenêtre")).toMatchObject({ kind: "message", text: expect.stringContaining("ne se modifient pas ici") });
  });
  it("agrandir une pièce : le fait aussitôt, et propose d'autres déplacements réalisables", () => {
    const area = (plan: Interior, name = "Chambre 1") => roomsOf(plan, open.shell).find((r) => r.name === name)!.area;
    const { plan, unit: after } = edited("Agrandis la chambre 1");
    expect(area(plan)).toBeGreaterThan(area(open.plan));
    const { suggestions, again } = ask("Agrandis la chambre 1") as Extract<InteriorReply, { kind: "edit" }>;
    expect(suggestions!.length).toBeGreaterThan(0);
    const next = { ...after, subject: { type: "room" as const, id: roomsOf(plan, open.shell).find((r) => r.name === "Chambre 1")!.id }, again, before: open.plan };
    for (const suggestion of suggestions!) expect(area(edited(suggestion, next).plan), suggestion).toBeGreaterThan(area(open.plan));
    expect(area(edited("Réduis le séjour").plan, "Séjour · Cuisine")).toBeLessThan(area(open.plan, "Séjour · Cuisine"));
  });
  it("demande de quelle pièce il s'agit", () => {
    const reply = ask("Vide la chambre");
    expect(reply).toMatchObject({ kind: "message", text: "De quelle pièce parlez-vous ?", suggestions: ["Vide la chambre 1", "Vide la chambre 2"] });
    for (const suggestion of (reply as { suggestions: string[] }).suggestions) edited(suggestion);
  });
  it("les exemples proposés sont tous compris", () => {
    for (const unit of layout.units.slice(0, 12)) {
      const { shell, plan } = interiorOf(program, unit.unitId, layout)!;
      const own: OpenUnit = { saved: { shell, plan }, design: program.design, shell, plan, rooms: roomsOf(plan, shell), roomId: null };
      for (const example of interiorExamples(own)) {
        expect(interpretInterior(example, layout.units, own)?.kind, `${unit.label} : ${example}`).toBe("edit");
      }
    }
  });
});

describe("ce qui ne concerne pas l'intérieur", () => {
  it("laisse les demandes sur le programme aux autres règles", () => {
    for (const text of [
      "Remplace 5 T2 par 5 T3", "Ajoute 2 T4", "Retire 3 T2", "Réduis la surface des T2 à 45 m²", "Ajoute un étage", "Propose-moi trois variantes",
      "Quels sont les points de vigilance du programme ?", "Transforme 5 T2 en T3", "Crée un nouveau scénario", "Compare les scénarios", "Combien de logements ?",
      "Mets les T3 au dernier étage", "Reviens à la version 2", "Fixe le budget à 8 millions d'euros", "Bonjour", "Ajoute un ascenseur",
    ]) {
      expect(ask(text), text).toBeNull();
      expect(ask(text, null), text).toBeNull();
    }
  });
  it("n'exécute jamais une phrase à moitié comprise", () => {
    for (const text of ["Ajoute un canapé et repeins la façade", "Vide le séjour sauf le canapé", "Ferme la cuisine et la terrasse", "Peins le séjour en bleu et la chambre en vert", "Mets un canapé rouge à pois"]) {
      expect(ask(text)?.kind, text).not.toBe("edit");
    }
  });
});
