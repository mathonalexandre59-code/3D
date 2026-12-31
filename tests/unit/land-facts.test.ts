import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { applyChange, firstStudy, studySite, workingAssumptions } from "@/domain/changes";
import { gatherShapes, communeOfParcel, parcelAt, rulesInLabel, tilesOver, zonesOf, type LandFacts } from "@/domain/land";
import { buildProgram, programSchema } from "@/domain/program";
import { insidePolygon, newSite, parcelName, polygonArea, siteArea, siteSchema, type Site } from "@/domain/site";
import { parcelsIn, readLand, searchPlaces } from "@/server/land/service";
import { landAnswer, parcelId, place } from "../fake-land.mjs";

/** Un service peut tomber en panne : les adresses qui contiennent ce texte ne répondent plus. */
let down: string[] = [];
beforeAll(() => {
  vi.stubGlobal("fetch", async (address: URL) => {
    const url = decodeURIComponent(String(address));
    if (down.some((part) => url.includes(part))) return new Response("", { status: 404 });
    const answer = landAnswer(String(address));
    return answer ? Response.json(answer) : new Response("", { status: 404 });
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterAll(() => vi.unstubAllGlobals());

const read = async (...numbers: number[]): Promise<LandFacts> => {
  const result = await readLand(numbers.map(parcelId), "", "2026-12-31");
  if (result.status !== "read") throw new Error(result.message);
  return result.facts;
};

describe("trouver la parcelle", () => {
  it("cherche une adresse, une référence, ou dit ce qui manque", async () => {
    expect(await searchPlaces("10 rue de l'essai Lille", null)).toMatchObject({ status: "found", places: [{ label: "10 Rue de l'Essai 59000 Lille", parcelId: null }] });
    expect(await searchPlaces("ZZ 1 Lille", null)).toMatchObject({ status: "found", places: [{ label: "Parcelle ZZ 1, Lille", parcelId: parcelId(1) }] });
    expect(await searchPlaces("ZZ 2", "59350")).toMatchObject({ status: "found", places: [{ parcelId: parcelId(2) }] });
    expect(await searchPlaces("ZZ 2", null)).toMatchObject({ status: "none", message: expect.stringContaining("Ajoutez la commune") });
    expect(await searchPlaces("ZZ 99 Lille", null)).toMatchObject({ status: "none", message: expect.stringContaining("n'existe pas au cadastre de Lille") });
    expect(await searchPlaces("adresse introuvable", null)).toMatchObject({ status: "none" });
    down = ["/geocodage"];
    expect(await searchPlaces("10 rue de l'essai", null)).toMatchObject({ status: "unavailable" });
    down = [];
  });

  it("donne les parcelles visibles, et retrouve celle d'une adresse posée sur le trottoir", async () => {
    const [west, south] = place(-40, -60);
    const [east, north] = place(100, 110);
    const answer = await parcelsIn([west, south, east, north]);
    if (answer.status !== "ok") throw new Error("parcelles");
    expect(answer.parcels).toHaveLength(6);
    const [lon, lat] = place(15, -2);
    expect(parcelAt(answer.parcels, { lon, lat })?.id).toBe(parcelId(1));
    const [awayLon, awayLat] = place(400, 400);
    expect(parcelAt(answer.parcels, { lon: awayLon, lat: awayLat })).toBeNull();
    // Trop loin pour choisir une parcelle : rien n'est demandé.
    expect(await parcelsIn([3, 50.6, 3.1, 50.7])).toEqual({ status: "ok", parcels: [], isPartial: true });

    const shapes = (...n: number[]) => answer.parcels.filter((p) => n.map(parcelId).includes(p.id));
    expect(gatherShapes(shapes(1, 2)).area).toBeCloseTo(62 * 60, -1);
    expect(gatherShapes(shapes(1, 6)).problem).toContain("ne se touchent pas");
  });

  it("rattache un arrondissement à sa commune", () => {
    expect(["75113", "69385", "13208", "59350"].map(communeOfParcel)).toEqual(["75056", "69123", "13055", "59350"]);
  });
});

describe("ce que l'on sait du terrain", () => {
  it("mesure la parcelle et trouve la rue, les voisins et les bâtiments", async () => {
    const facts = await read(1);
    expect(polygonArea(facts.outline)).toBeCloseTo(1800, -1);
    expect(facts.assumedShape).toBe(false);
    expect(facts.north).toBe(0);
    // Le seul côté sans voisin est au sud, le long de la rue.
    const [i] = facts.streets;
    expect(facts.streets).toHaveLength(1);
    expect(facts.outline[i].y).toBeGreaterThan(55);
    expect(facts.outline[(i + 1) % facts.outline.length].y).toBeGreaterThan(55);
    expect(facts.land.around.parcels.length).toBeGreaterThanOrEqual(4);
    expect(facts.land.around.buildings.map((b) => b.height).sort()).toEqual([6.1, 9.2, null].sort());
    // Le hangar de la parcelle n'est pas un voisin : il est à démolir ou à conserver.
    expect(facts.land.existing).toHaveLength(1);
    expect(polygonArea(facts.land.existing[0].outline)).toBeCloseTo(64, 0);
    expect(facts.land.address).toBe("12 Rue de l'Essai 59000 Lille");
    expect(facts.land.altitudes).toEqual({ low: 21, high: 21.8 });
    expect(facts.land.missing).toEqual([]);
  });

  it("range les contraintes, avec leur source et leur emplacement", async () => {
    const { land, outline } = await read(1);
    const [zone, woods, church, clay, plants] = land.constraints;
    expect(zone).toMatchObject({ kind: "zoning", code: "UA", label: "Zone UA", coverage: 1, areas: [], date: "2024-03-15" });
    expect(zone.url).toBe(`https://data.geopf.fr/annexes/gpu/documents/DU_59350/${"0".repeat(32)}/59350_reglement_20240315.pdf`);
    expect(zonesOf(land).map((z) => z.code)).toEqual(["UA"]);
    expect(woods).toMatchObject({ kind: "prescription", code: "EBC", label: "Espace boisé classé" });
    expect(woods.coverage).toBeCloseTo(8 / 60, 2);
    expect(woods.areas).toHaveLength(1);
    for (const p of woods.areas[0]) expect(p.y).toBeLessThan(9);
    expect(church).toMatchObject({ kind: "easement", code: "AC1", label: "Abords d'un monument historique", coverage: 1 });
    expect(church.detail).toContain("Chapelle de l'Essai");
    expect(clay).toMatchObject({ kind: "risk", code: "adresse", detail: "Signalé à cette adresse : niveau important." });
    expect(plants).toMatchObject({ kind: "risk", code: "commune" });
    expect(land.constraints).toHaveLength(5);
    expect(outline.length).toBe(4);
  });

  it("réunit deux parcelles : la limite entre elles disparaît", async () => {
    const facts = await read(1, 2);
    expect(facts.outline).toHaveLength(4);
    expect(polygonArea(facts.outline)).toBeCloseTo(62 * 60, -1);
    expect(facts.land.parcels.map((p) => parcelName(p.id))).toEqual(["ZZ 1", "ZZ 2"]);
  });

  it("dit ce qui n'a pas pu être lu, sans rien inventer", async () => {
    down = ["georisques", "wfs_du:zone_urba", "/altimetrie"];
    const { land } = await read(1);
    down = [];
    expect(land.missing.join(" ")).toMatch(/zonage du PLU.*Les risques.*L'altitude/);
    expect(land.constraints.some((c) => c.kind === "zoning" || c.kind === "risk")).toBe(false);
    expect(land.altitudes).toBeNull();
    down = ["parcelle"];
    expect(await readLand([parcelId(1)], "", "2026-12-31")).toMatchObject({ status: "error", message: expect.stringContaining("Le cadastre ne répond pas") });
    down = [];
    expect(await readLand([parcelId(1), parcelId(42)], "", "2026-12-31")).toMatchObject({ status: "error", message: expect.stringContaining("n'a pas été retrouvée") });
    expect(await readLand([parcelId(1), parcelId(6)], "", "2026-12-31")).toMatchObject({ status: "error", message: expect.stringContaining("ne se touchent pas") });
  });

  it("s'enregistre dans le programme, et un ancien projet reste lisible", async () => {
    const facts = await read(1, 2);
    const site = newSite(facts);
    expect(siteSchema.safeParse(site).success).toBe(true);
    const program = { ...buildProgram({ floorCount: 2, mix: { T1: 0, T2: 4, T3: 4, T4: 0, T5: 0 }, areas: { T1: 30, T2: 45, T3: 65, T4: 80, T5: 95 } }) };
    const saved = applyChange(program, { operations: [{ action: "set_site", site }], preserveTotalUnits: false });
    expect(saved).toMatchObject({ ok: true, program: { site: { land: { commune: { code: "59350" } } } } });
    // Avant cette version, un terrain n'avait ni parcelle ni zone à éviter.
    const old: Partial<Site> = { ...newSite({ outline: facts.outline, assumedShape: false }) };
    delete old.land;
    delete old.keepOut;
    expect(programSchema.parse({ ...program, site: old }).site).toMatchObject({ land: null, keepOut: [] });
  });

  it("couvre le plan de photos aériennes, sans en demander trop", async () => {
    const { land, outline } = await read(1);
    const tiles = tilesOver(land.anchor, { x: -40, y: -40, width: 110, height: 140 });
    expect(tiles.length).toBeGreaterThan(1);
    expect(tiles.length).toBeLessThanOrEqual(40);
    const covering = (p: { x: number; y: number }) => tiles.filter((t) => insidePolygon([t.at, { x: t.at.x + t.width, y: t.at.y }, { x: t.at.x + t.width, y: t.at.y + t.height }, { x: t.at.x, y: t.at.y + t.height }], p));
    for (const p of outline) expect(covering({ x: p.x + 0.5, y: p.y + 0.5 }).length).toBe(1);
  });
});

describe("règles écrites sur la carte", () => {
  it("lit une hauteur ou une emprise dans le nom d'une prescription, et elle seulement", () => {
    expect(rulesInLabel({ kind: "prescription", label: "Hauteur maximale : R+3, 13 m" })).toEqual([{ subject: "floors", min: null, max: 4 }, { subject: "height", min: null, max: 13 }]);
    expect(rulesInLabel({ kind: "prescription", label: "Emprise au sol maximale : 40 %" })).toEqual([{ subject: "footprint_share", min: null, max: 40 }]);
    expect(rulesInLabel({ kind: "prescription", label: "Espace boisé classé" })).toEqual([]);
    expect(rulesInLabel({ kind: "information", label: "Hauteur maximale : 13 m" })).toEqual([]);
  });
});

describe("étude sur une vraie parcelle", () => {
  const base = (facts: LandFacts, requirements = workingAssumptions([])) => ({
    ...buildProgram({ floorCount: 1, mix: { T1: 0, T2: 25, T3: 50, T4: 25, T5: 0 }, areas: { T1: 30, T2: 45, T3: 65, T4: 80, T5: 95 } }),
    site: siteSchema.parse(newSite(facts)),
    requirements,
  });
  /** Une parcelle étroite : 18 m de large, 110 m de profondeur. */
  const narrow = async (): Promise<LandFacts> => {
    const facts = await read(1);
    const outline = [{ x: 0, y: 0 }, { x: 18, y: 0 }, { x: 18, y: 110 }, { x: 0, y: 110 }];
    return { ...facts, outline, streets: [2], land: { ...facts.land, existing: [], around: { parcels: [], buildings: [] } } };
  };

  it("met de côté l'hypothèse qui empêche tout, et le dit", async () => {
    const facts = await narrow();
    const { options, relaxed, notes } = studySite(base(facts), 3);
    expect(options.length).toBeGreaterThan(0);
    expect(relaxed.map((r) => r.subject)).toEqual(["boundary_setback"]);
    expect(notes[0]).toContain("retrait par rapport aux limites : au moins 4 m");
    const start = firstStudy(base(facts), 3);
    expect(start.ok && start.program.requirements.map((r) => r.subject)).not.toContain("boundary_setback");
  });

  it("n'écarte jamais une vraie règle : elle est nommée", async () => {
    const facts = await narrow();
    const requirements = workingAssumptions([]).map((r) => (r.subject === "boundary_setback" ? { ...r, level: "required" as const, source: { ...r.source, kind: "user" as const } } : r));
    expect(studySite(base(facts, requirements), 3)).toMatchObject({ options: [], relaxed: [], notes: [expect.stringContaining("Ce qui bloque : « Retrait par rapport aux limites : au moins 4 m »")] });
  });

  it("dit quand la parcelle est trop étroite pour les immeubles dessinés", async () => {
    const facts = await narrow();
    const thin = { ...facts, outline: facts.outline.map((p) => ({ ...p, x: p.x / 2 })) };
    expect(studySite(base(thin), 3).notes[0]).toContain("trop étroit ou trop petit");
    expect(siteArea(newSite(thin))).toBe(990);
  });
});
