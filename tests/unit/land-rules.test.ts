import { describe, expect, it } from "vitest";
import { landToFind } from "@/domain/assistant";
import { choose, isChosen, offersOn, readReference, readRegulation, ruleState, tableMark, typeRule, zoneFamily, zoneTables, TOPIC_RULES, type TextPage, type Word } from "@/domain/land";
import type { Requirement } from "@/domain/requirements";
import { polygonArea, tracedPlot } from "@/domain/site";

// Un règlement inventé, écrit comme les vrais.
const PAGES: TextPage[] = [
  { page: 1, text: "PLU de l'Essai\nSommaire\nZone UA .... 3\nZone UB .... 5" },
  {
    page: 3,
    text: [
      "DISPOSITIONS APPLICABLES A LA ZONE UA",
      "ARTICLE UA 6 - IMPLANTATION PAR RAPPORT AUX VOIES",
      "Les constructions doivent être implantées avec un retrait minimal de 5 mètres par rapport à l'alignement.",
      "ARTICLE UA 7 - IMPLANTATION PAR RAPPORT AUX LIMITES SEPARATIVES",
      "La distance d'une construction aux limites séparatives doit être au moins égale à la moitié de sa hauteur, sans pouvoir être inférieure à 3 mètres.",
      "ARTICLE UA 9 - EMPRISE AU SOL",
      "L'emprise au sol des constructions ne peut excéder 40 % de la superficie du terrain.",
    ].join("\n"),
  },
  {
    page: 4,
    text: [
      "ARTICLE UA 10 - HAUTEUR MAXIMALE",
      "La hauteur maximale des constructions est fixée à 12 mètres.",
      "La hauteur des annexes ne peut excéder 3,50 mètres.",
      "ARTICLE UA 12 - STATIONNEMENT",
      "Il est exigé 1 place de stationnement par logement.",
    ].join("\n"),
  },
  { page: 5, text: "DISPOSITIONS APPLICABLES A LA ZONE UB\nARTICLE UB 10 - HAUTEUR MAXIMALE\nLa hauteur maximale des constructions est fixée à 7 mètres." },
];

describe("lire un règlement", () => {
  const reading = readRegulation(PAGES, "UA");
  const main = (topic: (typeof reading.topics)[number]["topic"]) => reading.topics.find((t) => t.topic === topic)!.candidates.filter((c) => !c.isSpecial && !c.isElsewhere).map(({ subject, min, max, page }) => ({ subject, min, max, page }));

  it("ne garde que le chapitre de la zone", () => {
    expect(reading.chapter).toBe("UA");
    expect(reading.pages).toEqual({ first: 3, last: 4 });
    expect(main("height")).toEqual([{ subject: "height", min: null, max: 12, page: 4 }]);
    expect(main("street")).toEqual([{ subject: "street_setback", min: 5, max: null, page: 3 }]);
    expect(main("footprint")).toEqual([{ subject: "footprint_share", min: null, max: 40, page: 3 }]);
    expect(main("parking")).toEqual([{ subject: "parking_per_unit", min: 1, max: null, page: 4 }]);
    expect(main("boundary")).toEqual(expect.arrayContaining([expect.objectContaining({ subject: "boundary_height", min: 0.5 }), expect.objectContaining({ subject: "boundary_setback", min: 3 })]));
  });
  it("met les annexes à part, et cite la phrase", () => {
    const height = reading.topics.find((t) => t.topic === "height")!;
    expect(height.candidates.find((c) => c.max === 3.5)?.isSpecial).toBe(true);
    expect(height.candidates[0].quote).toContain("La hauteur maximale des constructions est fixée à 12 mètres");
  });
  it("cherche du secteur le plus précis au plus large", () => {
    expect(zoneFamily("UCb").slice(0, 2)).toEqual(["UCb", "UC"]);
    expect(readRegulation(PAGES, "UAa").chapter).toBe("UA");
    expect(readRegulation(PAGES, "N").chapter).toBeNull();
  });

  it("ne retient rien sans l'utilisateur, puis garde la source", () => {
    const offers = offersOn("height", reading, { label: "Règlement de l'Essai", date: "2024-03-15" }, null);
    expect(ruleState("height", [], reading, offers).state).toBe("offered");
    const kept = choose([], offers.main[0], "r1");
    expect(kept).toMatchObject([{ subject: "height", max: 12, level: "required", source: { label: "Règlement de l'Essai", page: 4, date: "2024-03-15" } }]);
    expect(isChosen(offers.main[0], kept)).toBe(true);
    expect(ruleState("height", kept, reading, offers).state).toBe("chosen");
    const [field] = TOPIC_RULES.height.fields;
    const typed = typeRule(kept, field, 9, "r2") as Requirement[];
    expect(typed).toMatchObject([{ subject: "height", max: 9, source: { kind: "user" } }]);
    expect(typeRule(typed, field, null, "r3")).toEqual([]);
    expect(typeRule([], field, -4, "r4")).toEqual(expect.any(String));
  });
});

describe("lire un tableau, une colonne par zone", () => {
  /** Les mots d'un tableau dessiné : chaque case à sa place sur la page. */
  const words = (rows: [number, [number, string][]][]): Word[] => rows.flatMap(([y, cells]) => cells.map(([x, text]) => ({ text, x, y, width: text.length * 5, height: 10 })));
  const table = words([
    [100, [[60, "Hauteur maximale par zone"]]],
    [130, [[200, "UA"], [300, "UB"], [400, "UC"]]],
    [150, [[60, "Hauteur"], [195, "12 m"], [295, "9 m"], [395, "7 m"]]],
    [170, [[60, "Emprise"], [195, "60 %"], [295, "45 %"], [395, "25 %"]]],
  ]);
  it("ne mélange pas les zones", () => {
    const { tables } = zoneTables(table);
    expect(tables).toHaveLength(1);
    const cell = (label: string, zone: string) => tables[0].rows.find((r) => r.label.startsWith(label))?.cells.find((c) => c.zones.includes(zone))?.text;
    expect([cell("Hauteur", "UA"), cell("Hauteur", "UC"), cell("Emprise", "UB")]).toEqual(["12 m", "7 m", "45 %"]);
    const pages: TextPage[] = [{ page: 7, text: `DISPOSITIONS APPLICABLES A LA ZONE U\nHAUTEUR MAXIMALE DES CONSTRUCTIONS\n${tableMark(0)}`, tables }];
    const height = readRegulation(pages, "UB").topics.find((t) => t.topic === "height")!;
    expect(height.candidates.filter((c) => !c.isElsewhere).map((c) => c.max)).toEqual([9]);
  });
  it("comprend une croix dans la ligne « à l'alignement »", () => {
    const { tables } = zoneTables(words([[130, [[250, "UA"], [350, "UB"]]], [150, [[60, "A l'alignement"], [250, "x"]]], [170, [[60, "Retrait minimum"], [345, "5 m"]]]]));
    const pages: TextPage[] = [{ page: 8, text: `DISPOSITIONS APPLICABLES A LA ZONE U\nIMPLANTATION PAR RAPPORT AUX VOIES\n${tableMark(0)}`, tables }];
    const at = (zone: string) => readRegulation(pages, zone).topics.find((t) => t.topic === "street")!.candidates.filter((c) => !c.isElsewhere).map((c) => c.min);
    expect(at("UA")).toEqual([0]);
    expect(at("UB")).toEqual([5]);
  });
  it("ne voit pas de tableau dans un texte ordinaire", () => {
    expect(zoneTables(words([[100, [[60, "Les constructions de la zone UA sont autorisées."]]], [115, [[60, "Elles respectent les articles suivants."]]]])).tables).toEqual([]);
  });
});

describe("références et adresses", () => {
  it("lit une référence cadastrale, et la distingue d'une adresse", () => {
    expect(readReference("AB 123 Roubaix")).toEqual({ id: null, section: "AB", number: "0123", prefix: "000", place: "ROUBAIX" });
    expect(readReference("59512000BS0053")).toMatchObject({ id: "59512000BS0053" });
    expect(readReference("section b n° 45 à Cysoing")).toMatchObject({ section: "0B", number: "0045", place: "CYSOING" });
    expect(readReference("12 B rue de Lille")).toBeNull();
  });
  it("ouvre la carte quand la phrase ne donne que le terrain", () => {
    const cases: [string, string | null][] = [
      ["Mon terrain est au 12 rue des Quatre Vents à Cysoing", "12 rue des Quatre Vents à Cysoing"],
      ["L'adresse du terrain : 5 chemin du Moulin, Templeuve", "5 chemin du Moulin, Templeuve"],
      ["Ma parcelle est la AB 123 à Cysoing", "AB 123 CYSOING"],
      ["Cherche la parcelle AB 109 à Cysoing", "AB 109 CYSOING"],
      ["AB 109 Cysoing", "AB 109 CYSOING"],
      // Le reste est traité ailleurs : programme, consignes, questions.
      ["Mon terrain est à Lille", null],
      ["Mon terrain est au nord de la rue", null],
      ["Terrain de 1 200 m², rue au sud", null],
      ["Le projet est au 12 rue de Lille avec 40 logements", null],
      ["Parcelle AB 123, 1 200 m², R+3 maximum", null],
      ["Remplace 5 T2 par 5 T3", null],
      ["T4 12", null],
      ["Quelle est l'adresse du terrain ?", null],
    ];
    for (const [text, expected] of cases) expect([text, landToFind(text)]).toEqual([text, expected]);
  });
});

describe("tracer le terrain sur un plan", () => {
  const scale = { a: { x: 0, y: 500 }, b: { x: 200, y: 500 }, meters: 10 };
  const drawn = [{ x: 100, y: 100 }, { x: 700, y: 100 }, { x: 700, y: 900 }, { x: 100, y: 900 }];
  it("tient ses dimensions de l'échelle donnée, dans les deux sens de tracé", () => {
    const plot = tracedPlot(drawn, [2], scale);
    expect(plot).toMatchObject({ streets: [2], problem: null });
    expect(plot.area).toBeCloseTo(30 * 40, 5);
    const reversed = tracedPlot([...drawn].reverse(), [0], scale);
    expect(polygonArea(reversed.outline)).toBeCloseTo(1200, 5);
    // La rue reste du même côté : en bas de la page.
    for (const { outline, streets: [i] } of [plot, reversed]) expect([outline[i].y, outline[(i + 1) % 4].y]).toEqual([40, 40]);
  });
  it("refuse un contour qui se croise ou une échelle absurde", () => {
    expect(tracedPlot([drawn[0], drawn[2], drawn[1], drawn[3]], [], scale).problem).toEqual(expect.any(String));
    expect(tracedPlot(drawn, [], { ...scale, meters: 5000 }).problem).toContain("vérifiez l'échelle");
  });
});
