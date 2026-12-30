import { describe, expect, it } from "vitest";
import { BRIEF_FORMS, interpretLocally, replyToBrief } from "@/domain/assistant";
import { describeFound, operationsFrom, readBrief, sentencesOf, type Found } from "@/domain/brief";
import { applyChange } from "@/domain/changes";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { MAX_REQUIREMENTS, mergeRequirements, requirementsSchema, describeRequirement } from "@/domain/requirements";
import { polygonArea } from "@/domain/site";

const counter = () => {
  let n = 0;
  return () => `c${++n}`;
};
const program = programFromBrief(HORIZON_BRIEF, counter());
const read = (text: string) => readBrief(text, { source: { kind: "brief" }, createId: counter() });
/** « street_setback ≥ 5 » : une écriture courte, pour comparer. */
const brief = (found: Found) => {
  if (found.kind !== "requirement") return found.kind;
  const { subject, typology, min, max, level } = found.requirement;
  return `${subject}${typology ? ` ${typology}` : ""} ${min ?? ""}..${max ?? ""}${level === "wish" ? " ?" : ""}`;
};
const found = (text: string) => read(text).readings.map((r) => brief(r.found));

describe("lecture des consignes", () => {
  it.each([
    ["La hauteur des constructions ne peut excéder 15 mètres au faîtage.", ["height ..15"]],
    ["Hauteur max. 12 m", ["height ..12"]],
    ["L'emprise au sol des constructions ne peut excéder 60 % de la superficie du terrain.", ["footprint_share ..60"]],
    ["Le CES est de 0,45", ["footprint_share ..45"]],
    ["Il faut 35 % de pleine terre", ["green_share 35.."]],
    ["Les constructions doivent être implantées à une distance au moins égale à la moitié de leur hauteur, sans pouvoir être inférieure à 3 mètres.", ["boundary_height 0.5..", "boundary_setback 3.."]],
    ["Retrait de 5 m par rapport à la rue et de 4 m par rapport aux limites séparatives.", ["street_setback 5..", "boundary_setback 4.."]],
    ["12 m entre deux bâtiments", ["building_gap 12.."]],
    ["1,5 place par logement en sous-sol", ["parking_per_unit 1.5..", "parking_mode"]],
    ["4 niveaux maximum", ["floors ..4"]],
    ["R+3 maximum", ["floors ..4"]],
    ["Les T3 doivent faire entre 62 et 68 m²", ["typology_area T3 62..68"]],
    ["Pas plus de 20 % de T1", ["typology_share T1 ..20"]],
    ["30 % de T4", ["typology_share T4 30..30 ?"]],
    ["Pas plus de 45 logements", ["units ..45"]],
    ["Idéalement 30 % d'espaces verts", ["green_share 30.. ?"]],
    ["Budget de 8 millions d'euros", ["budget"]],
  ])("%s", (text, expected) => {
    expect(found(text)).toEqual(expected);
    expect(read(text).complete).toBe(true);
  });

  it("garde la phrase et la page d'où vient chaque consigne", () => {
    const { readings } = readBrief([{ page: 12, text: "Article UB 10.\nLa hauteur maximale est de 12 m." }], { source: { kind: "document", label: "PLU" } });
    const [height] = readings.flatMap((r) => (r.found.kind === "requirement" ? [r.found.requirement] : []));
    expect(height.source).toMatchObject({ kind: "document", label: "PLU", page: 12 });
    expect(height.source.quote).toContain("hauteur maximale est de 12 m");
  });

  it("annonce ce qu'il n'a pas lu, sans rien deviner", () => {
    const { readings, unread, complete } = read("Tous les logements doivent être accessibles.\nIl est exigé 1 place pour 60 m² de surface de plancher.");
    expect(readings).toEqual([]);
    expect(complete).toBe(false);
    expect(unread).toHaveLength(2);
    expect(unread.every((u) => u.looksImportant)).toBe(true);
  });

  it.each([
    ["Retrait de 5 m sur rue et de 4 m en limite", ["Retrait par rapport à la rue : au moins 5 m", "Retrait par rapport aux limites : au moins 4 m"]],
    ["Recul de 5 m sur rue, 4 m en limites séparatives", ["Retrait par rapport à la rue : au moins 5 m", "Retrait par rapport aux limites : au moins 4 m"]],
    ["Retrait latéral de 3 m", ["Retrait par rapport aux limites : au moins 3 m"]],
    ["Retrait de 6 m en fond de parcelle", ["Retrait par rapport aux limites : au moins 6 m"]],
  ])("distingue la rue et les limites : %s", (text, expected) => {
    const { readings, unread } = read(text);
    expect(readings.map((r) => describeFound(r.found))).toEqual(expected);
    expect(unread).toEqual([]);
  });

  it.each([
    ["Terrain : 3200 m², façade de 48 m sur la rue", ["Terrain de 3 200 m²"]],
    ["1 place par logement et 1 place visiteur pour 10 logements", ["Places de stationnement par logement : au moins 1"]],
    ["Au moins 30 % de la surface du terrain doit être traitée en espaces verts, dont 20 % en pleine terre", ["Espaces verts : au moins 30 %"]],
    ["Hauteur maximum de 12 m sur rue et 9 m en fond de parcelle", ["Hauteur des bâtiments : 12 m au plus"]],
    ["Hauteur : 13 m à l'égout, 16 m au faîtage", ["Hauteur des bâtiments : 13 m au plus"]],
    ["Recul de 10 m par rapport à la voie ferrée", []],
  ])("ne prend pas un chiffre pour une autre règle, et le dit : %s", (text, expected) => {
    const { readings, unread, complete } = read(text);
    expect(readings.map((r) => describeFound(r.found).replace(/[\u00a0\u202f]/g, " "))).toEqual(expected);
    expect(complete).toBe(false);
    expect(unread).toMatchObject([{ looksImportant: true, isPartial: expected.length > 0 }]);
  });

  it("lit une largeur et une profondeur de terrain", () => {
    expect(read("Largeur du terrain 45 m, profondeur 60 m").readings.map((r) => r.found)).toEqual([{ kind: "site_size", width: 45, depth: 60 }]);
  });

  it("signale un chiffre resté sans lecture dans une phrase lue", () => {
    const { readings, unread, complete } = read("La hauteur maximale est de 12 m, avec un étage en attique reculé de 2 m au moins.");
    expect(readings.length).toBeGreaterThan(0);
    expect(complete).toBe(false);
    expect(unread).toMatchObject([{ isPartial: true, looksImportant: true }]);
  });

  it("ne coupe pas une phrase après « max. » ni dans un nombre", () => {
    expect(sentencesOf("Hauteur max. 12 m. Emprise 0.5. Fin")).toEqual(["Hauteur max. 12 m", "Emprise 0.5", "Fin"]);
  });

  it("n'écrit que des consignes valables, une par sujet", () => {
    const list = read("Hauteur maximale 12 m. Hauteur maximale 15 m. Emprise 300 % maximum. Retrait de 5 m sur la rue.").readings.flatMap((r) => (r.found.kind === "requirement" ? [r.found.requirement] : []));
    const merged = mergeRequirements([], list);
    expect(merged.map(describeRequirement)).toEqual(["Hauteur des bâtiments : 15 m au plus", "Retrait par rapport à la rue : au moins 5 m"]);
    expect(requirementsSchema.safeParse(merged).success).toBe(true);
    expect(MAX_REQUIREMENTS).toBeGreaterThan(20);
  });
});

describe("du texte au programme", () => {
  it("crée le terrain, l'oriente et applique le mode de stationnement", () => {
    const { operations } = operationsFrom(read("Terrain de 40 m x 60 m. Rue au sud. Stationnement en sous-sol.").readings.map((r) => r.found), program, 50.5);
    const result = applyChange(program, { operations, preserveTotalUnits: false });
    expect(result.ok && result.program.site).toMatchObject({ assumedShape: false, north: 0, parking: "underground", latitude: 50.5 });
    expect(result.ok && polygonArea(result.program.site!.outline)).toBe(2400);
  });

  it("dit que la forme est supposée quand seule la surface est connue", () => {
    const { operations } = operationsFrom(read("Terrain de 2 500 m²").readings.map((r) => r.found), program);
    expect(operations).toMatchObject([{ action: "set_site", site: { assumedShape: true, north: null } }]);
  });
});

const REQUEST = "Je dispose d'un terrain de 2 500 m² à Lille. Propose-moi trois scénarios de construction pour y réaliser une résidence de logements sociaux.";
const ask = (text: string, from = program) => {
  const interpretation = interpretLocally(text, from);
  if (interpretation?.kind !== "brief") throw new Error(`Compris autrement : ${interpretation?.kind}`);
  return replyToBrief(interpretation, { program: from, scenarioNames: ["Scénario A"], commune: null, said: text });
};

describe("terrain et consignes dans la conversation", () => {
  it("propose trois implantations calculées, avec les hypothèses annoncées", () => {
    const reply = ask(REQUEST);
    if (reply.kind !== "variants") throw new Error(reply.kind);
    expect(reply.items).toHaveLength(3);
    expect(reply.notes.join(" ")).toContain("hypothèses de travail");
    expect(reply.notes.join(" ")).toContain("forme du terrain est supposée");
    expect(reply.notes.join(" ")).toContain("Lille");
    for (const { request, totalUnits } of reply.items) {
      const result = applyChange(program, request!);
      expect(result.ok && result.program.units.length).toBe(totalUnits);
      expect(result.ok && polygonArea(result.program.site!.outline)).toBeCloseTo(2500, 0);
      expect(result.ok && result.program.requirements.every((r) => r.source.kind === "assumption" && r.level === "wish")).toBe(true);
    }
  });

  it("enregistre une consigne avec les mots de l'utilisateur, puis la retire", () => {
    const reply = ask("Hauteur maximale 12 m");
    if (reply.kind !== "proposal" || reply.proposal.action.type !== "change") throw new Error(reply.kind);
    const result = applyChange(program, reply.proposal.action.request);
    if (!result.ok) throw new Error(result.message);
    expect(result.program.requirements).toMatchObject([{ subject: "height", max: 12, source: { kind: "chat", quote: "Hauteur maximale 12 m" } }]);
    const removal = ask("Retire la consigne de hauteur", result.program);
    expect(removal.kind === "proposal" && removal.proposal.summary).toContain("onsigne retirée");
  });

  it("demande le terrain avant toute étude", () => {
    const reply = ask("Que peut-on construire sur ce terrain ?");
    expect(reply.kind === "message" && reply.text).toContain("besoin du terrain");
  });

  it.each(["Ajoute 3 T4", "Passe le bâtiment à 5 niveaux", "Je veux 40 T3", "Propose trois variantes", "Quels sont les loyers à Lille ?", "Ajoute au moins 3 T4"])(
    "laisse aux autres règles : %s",
    (text) => expect(interpretLocally(text, program)?.kind).not.toBe("brief"),
  );

  it.each(["Les consignes sont-elles respectées ?", "Quelle est l'emprise au sol ?", "Combien de places de stationnement ?"])("répond à : %s", (text) => {
    expect(interpretLocally(text, program)).toMatchObject({ kind: "question" });
  });

  it("lit en entier chaque forme que l'IA peut écrire", () => {
    for (const form of BRIEF_FORMS) {
      const text = form
        .replace(/\{nord[^}]*\}/, "sud-ouest")
        .replace(/\{hauteur[^}]*\}/, "retrait")
        .replaceAll("{n}", form.startsWith("Terrain") ? "60" : form.includes("place de") ? "1,2" : form.startsWith("Propose") ? "3" : "20");
      expect({ text, ...readBrief(text) }).toMatchObject({ complete: true, unread: [] });
    }
  });
});
